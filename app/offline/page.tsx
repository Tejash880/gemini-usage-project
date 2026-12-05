export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 text-center">
      <h1 className="text-2xl font-semibold">You are offline</h1>
      <p className="mt-2 max-w-md text-sm text-text-secondary">
        EdgeLog needs a network connection to sync your trades and analytics. Reconnect and refresh to continue.
      </p>
    </main>
  );
}
