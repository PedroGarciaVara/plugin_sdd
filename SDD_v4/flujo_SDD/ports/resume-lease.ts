export type ResumeLeaseClaim =
  | { status: "claimed"; eventId: string; leaseToken: string; expiresAt: string }
  | { status: "busy" | "replay" | "conflict"; eventId: string };

export interface ResumeLeasePort {
  claim(eventId: string, projectId: string, threadId: string): ResumeLeaseClaim;
  finish(eventId: string, leaseToken: string, outcome: "completed" | "failed"): boolean;
}
