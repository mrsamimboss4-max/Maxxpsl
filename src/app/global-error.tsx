"use client";

import Link from "next/link";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" className="dark">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] px-6 text-center text-[#fafafa]">
        <p className="font-mono text-xs tracking-widest text-red-400 uppercase">
          500 · Server Error
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Unexpected Error
        </h1>
        <p className="mt-3 max-w-md text-sm text-zinc-400">
          Something went wrong while loading this view.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-full bg-[#fafafa] px-5 py-2.5 text-sm font-medium text-[#09090b] transition-colors hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            Try Again
          </button>
          <Link
            href="/en"
            className="rounded-full border border-zinc-800 px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
          >
            Home
          </Link>
        </div>
      </body>
    </html>
  );
}
