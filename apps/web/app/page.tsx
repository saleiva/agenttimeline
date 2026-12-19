import { LiveTimeline } from './LiveTimeline';

export default function Page() {
  return (
    <main className="h-dvh w-full">
      <h1 className="sr-only">Agent timeline</h1>
      <LiveTimeline />
    </main>
  );
}
