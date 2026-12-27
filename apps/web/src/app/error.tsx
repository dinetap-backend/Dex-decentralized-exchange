"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="panel p-6">
      <h1 className="text-lg font-semibold">This page failed to load</h1>
      <button className="btn mt-4" onClick={reset}>Try again</button>
    </div>
  );
}
