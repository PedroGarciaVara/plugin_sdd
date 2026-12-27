const port = process.env.SDD_PORT ?? "4123";
const url = `http://127.0.0.1:${port}/api/health`;
const timeoutAt = Date.now() + 30_000;

while (Date.now() < timeoutAt) {
  try {
    const response = await fetch(url);
    if (response.ok) process.exit(0);
  } catch {
    // The backend is still starting.
  }
  await new Promise((resolve) => setTimeout(resolve, 150));
}

console.error(`Backend unavailable after 30s at ${url}`);
process.exit(1);
